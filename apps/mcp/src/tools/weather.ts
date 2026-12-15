import { area } from "../endpoint-tool.ts";

const weather = area("weather");

export const weatherTools = [
  weather("getSettings", "weather_settings_get", {
    description:
      "Read the weather settings revision and whether this installation permits configuring a location.",
  }),
  weather("updateSettings", "weather_settings_set", {
    description:
      "Replace weather settings using the current revision. A null location disables weather.",
    fields: {
      location: "Latitude and longitude in signed integer tenths of a degree, or null to clear.",
      unit: "Temperature unit: celsius or fahrenheit.",
    },
    destructive: true,
  }),
  weather("get", "weather_get", {
    description:
      "Read the current household forecast or its disabled or unavailable state. Temperatures use the configured units.",
    output: "weather",
    openWorld: true,
  }),
];
