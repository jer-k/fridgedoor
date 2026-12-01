import { Schema } from "effect";
import { photos } from "./photos/manifest.ts";

export { photos };

export const Look = Schema.Literals(["gallery", "ambient", "fridge-door"]);

type Photo = (typeof photos)[keyof typeof photos];

const fullDate = new Intl.DateTimeFormat("en-US", {
  dateStyle: "long",
  timeZone: "UTC",
});

const weekday = new Intl.DateTimeFormat("en-US", {
  weekday: "long",
  timeZone: "UTC",
});

export function photoDate(photo: Photo) {
  return fullDate.format(new Date(photo.date));
}

export function photoWeekday(photo: Photo) {
  return weekday.format(new Date(photo.date));
}
