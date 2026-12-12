import { photos } from "./photos/manifest.ts";

export { photos };

type Photo = (typeof photos)[keyof typeof photos];

const fullDate = new Intl.DateTimeFormat("en-US", {
  dateStyle: "long",
  timeZone: "UTC",
});

export function photoDate(photo: Photo) {
  return fullDate.format(new Date(photo.date));
}
