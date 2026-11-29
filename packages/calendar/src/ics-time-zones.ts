import { Schema } from "effect";
import { tzlib_get_ical_block, tzlib_get_timezones } from "timezones-ical-library";
import { TimeZone } from "./model.ts";

const isTimeZone = Schema.is(TimeZone);

/** The CLDR windowsZones.xml territory 001 entries give the global default for each Windows ID. */
const windowsZones = new Map([
  ["Dateline Standard Time", "Etc/GMT+12"],
  ["UTC", "UTC"],
  ["Hawaiian Standard Time", "Pacific/Honolulu"],
  ["Alaskan Standard Time", "America/Anchorage"],
  ["Pacific Standard Time", "America/Los_Angeles"],
  ["Pacific Standard Time (Mexico)", "America/Tijuana"],
  ["US Mountain Standard Time", "America/Phoenix"],
  ["Mountain Standard Time", "America/Denver"],
  ["Central Standard Time", "America/Chicago"],
  ["Central Standard Time (Mexico)", "America/Mexico_City"],
  ["Eastern Standard Time", "America/New_York"],
  ["US Eastern Standard Time", "America/Indianapolis"],
  ["Atlantic Standard Time", "America/Halifax"],
  ["Newfoundland Standard Time", "America/St_Johns"],
  ["SA Eastern Standard Time", "America/Cayenne"],
  ["E. South America Standard Time", "America/Sao_Paulo"],
  ["Argentina Standard Time", "America/Buenos_Aires"],
  ["GMT Standard Time", "Europe/London"],
  ["Greenwich Standard Time", "Atlantic/Reykjavik"],
  ["W. Europe Standard Time", "Europe/Berlin"],
  ["Central Europe Standard Time", "Europe/Budapest"],
  ["Romance Standard Time", "Europe/Paris"],
  ["Central European Standard Time", "Europe/Warsaw"],
  ["E. Europe Standard Time", "Europe/Chisinau"],
  ["FLE Standard Time", "Europe/Kyiv"],
  ["Turkey Standard Time", "Europe/Istanbul"],
  ["Russian Standard Time", "Europe/Moscow"],
  ["South Africa Standard Time", "Africa/Johannesburg"],
  ["Egypt Standard Time", "Africa/Cairo"],
  ["Israel Standard Time", "Asia/Jerusalem"],
  ["Arabian Standard Time", "Asia/Dubai"],
  ["India Standard Time", "Asia/Kolkata"],
  ["China Standard Time", "Asia/Shanghai"],
  ["Singapore Standard Time", "Asia/Singapore"],
  ["Taipei Standard Time", "Asia/Taipei"],
  ["Tokyo Standard Time", "Asia/Tokyo"],
  ["Korea Standard Time", "Asia/Seoul"],
  ["W. Australia Standard Time", "Australia/Perth"],
  ["Cen. Australia Standard Time", "Australia/Adelaide"],
  ["E. Australia Standard Time", "Australia/Brisbane"],
  ["AUS Eastern Standard Time", "Australia/Sydney"],
  ["Tasmania Standard Time", "Australia/Hobart"],
  ["New Zealand Standard Time", "Pacific/Auckland"],
]);

/** Resolve an IANA name, a common Windows ID or a slash-prefixed TZID. Return undefined for unknown names. */
export function ianaZone(name: string): string | undefined {
  const mapped = windowsZones.get(name) ?? name.replace(/^\//, "");

  return isTimeZone(mapped) ? mapped : undefined;
}

const bundledZones = tzlib_get_timezones();

const bundledByName = new Map(
  Array.isArray(bundledZones) ? bundledZones.map((name) => [name.toLowerCase(), name]) : [],
);

/** The bundled lookup is pure for known IDs. Use UTC for unresolved names. */
export function zoneBlock(name: string): string {
  const mapped = ianaZone(name);
  const key = bundledByName.get(mapped?.toLowerCase() ?? "") ?? "UTC";
  const block = tzlib_get_ical_block(key);

  if (Array.isArray(block) && block[0] !== undefined) return block[0];
  throw new Error(`Missing the bundled VTIMEZONE for ${key}`);
}
