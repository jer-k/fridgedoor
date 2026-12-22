function surface(width: number, height: number) {
  const canvas = document.createElement("canvas");

  canvas.width = width;
  canvas.height = height;

  const pen = canvas.getContext("2d");

  if (!pen) throw new Error("Canvas is unavailable.");

  pen.fillStyle = "white";
  pen.fillRect(0, 0, width, height);

  return pen;
}

export function sampleSchedule() {
  const pen = surface(900, 520);

  pen.fillStyle = "#205445";
  pen.fillRect(0, 0, 900, 140);
  pen.fillStyle = "white";
  pen.font = "bold 60px Georgia";
  pen.fillText("School dates", 48, 90);
  pen.font = "bold 38px system-ui";
  pen.fillText("MAY 2027", 635, 87);

  for (const [index, [date, name]] of [
    ["May 3", "Book fair"],
    ["May 7", "Field trip"],
    ["May 12", "Spring concert"],
  ].entries()) {
    const y = 225 + 120 * index;

    pen.fillStyle = "#17342b";
    pen.font = "bold 51px system-ui";
    pen.fillText(date ?? "", 48, y);
    pen.font = "48px system-ui";
    pen.fillText(name ?? "", 325, y);
    pen.fillStyle = "#d6e2db";
    pen.fillRect(48, y + 40, 804, 2);
  }

  return pen.canvas.toDataURL();
}

export async function preparePhoto(file: File) {
  const photo = new Image();
  const url = URL.createObjectURL(file);

  try {
    photo.src = url;
    await photo.decode();

    const scale = Math.min(1, 1024 / Math.max(photo.naturalWidth, photo.naturalHeight));

    const pen = surface(
      Math.max(1, Math.round(photo.naturalWidth * scale)),
      Math.max(1, Math.round(photo.naturalHeight * scale)),
    );

    pen.drawImage(photo, 0, 0, pen.canvas.width, pen.canvas.height);

    return pen.canvas.toDataURL("image/jpeg", 0.92);
  } finally {
    URL.revokeObjectURL(url);
  }
}
