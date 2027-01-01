"""Generate document-style schedules independently of the public benchmark."""

import json
import random
from concurrent.futures import ProcessPoolExecutor
from datetime import date, timedelta
from functools import lru_cache
from pathlib import Path
from tempfile import TemporaryDirectory

from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps

ROOT = Path(__file__).resolve().parents[2] / "build" / "dataset-documents"
FONTS = Path("/System/Library/Fonts/Supplemental")
FAMILIES = ("annual", "memo", "table", "flyer", "photo")
PLACES = [
    "Alder",
    "Cedar",
    "Wren",
    "Granite",
    "Birch",
    "Cypress",
    "Juniper",
    "Maple",
    "Sutton",
    "Mill",
    "Harbor",
    "Fox",
    "Blue",
    "Copper",
    "Lake",
    "River",
    "Aspen",
    "Willow",
    "Spring",
    "Sunset",
    "Brighton",
    "Ash",
    "Oak",
    "Pine",
    "West",
]
LANDS = [
    "Heights",
    "Hollow",
    "Park",
    "Bay",
    "Point",
    "Crossing",
    "Falls",
    "Ridge",
    "Valley",
    "Hills",
    "Grove",
    "Lake",
    "Junction",
    "Creek",
    "Springs",
    "Bend",
    "Plains",
    "Landing",
    "View",
    "Cliff",
]
NAMES = [
    "Mira",
    "Jude",
    "Robin",
    "Sam",
    "Pearl",
    "Cal",
    "Quinn",
    "Fern",
    "Theo",
    "Nora",
    "Kit",
    "August",
    "Fran",
    "Tess",
    "Jack",
    "Vera",
    "Ada",
    "Eli",
    "Lee",
    "Nina",
    "Ruth",
    "Anya",
    "Lulu",
    "Finley",
    "Ravi",
]
NOUNS = [
    "Sparrows",
    "Sailboats",
    "Strings",
    "Giants",
    "Owls",
    "Coyotes",
    "Pines",
    "Horns",
    "Riders",
    "Diamonds",
    "Lights",
    "Suns",
    "Comets",
    "Cats",
    "Ramblers",
    "Runners",
    "Lanterns",
    "Satellites",
    "Rockets",
    "Stars",
]
PROGRAMS = (
    "Community Events",
    "Library Programs",
    "School Calendar",
    "Meet Schedule",
    "Summer Concerts",
    "Arts & Culture",
)
DATES = (
    "%A, %B %-d, %Y",
    "%B %-d, %Y",
    "%A, %B %-d",
    "%a, %b %-d",
    "%B %-d",
    "%b. %-d",
    "%-m/%-d/%y",
    "%m/%d/%Y",
    "%-m/%-d",
    "%Y-%m-%d",
)
PALETTES = (
    ("#1c4056", "#d9ecf2"),
    ("#7b2246", "#f7e6ee"),
    ("#13483f", "#cee9d8"),
    ("#313865", "#e0e4fa"),
    ("#3b332f", "#fff0c2"),
    ("#712818", "#f8ddca"),
)


def place(rng):
    return rng.choice(PLACES) + " " + rng.choice(LANDS)


def title(rng, program):
    town = place(rng)
    who = rng.choice(NAMES)
    if program == 0:
        return town + rng.choice(
            (
                " Fair",
                " Lantern Walk",
                " Parade",
                " Cleanup",
                " Street Market",
                " Open House",
                " Food Festival",
                " Night Out",
                " Bike Ride",
                " Ice Cream Social",
            )
        )
    if program == 1:
        return rng.choice(
            (
                "The " + town + " Mystery",
                "A Letter to " + who,
                "The Lost " + rng.choice(NOUNS),
                "Beyond " + town,
                who + " and the " + rng.choice(NOUNS),
                "Storytime with " + who,
                who + "'s Garden",
                "Tales of " + town,
            )
        )
    if program == 2:
        return rng.choice(
            (
                "Fall Concert",
                "Parent Night",
                "Art Show",
                "Science Fair",
                "Book Exchange",
                "Family Picnic",
                "Talent Show",
                "Awards Ceremony",
                "Field Day",
                "Winter Concert",
                "Math Night",
                "Picture Day",
                "Open House",
                "Club Signups",
                "Teacher Work Day",
                "Student Showcase",
                "School Carnival",
                "PTO Meeting",
                "Board Meeting",
                "Spring Break",
                "Early Release",
                "Staff Development Day",
                "Kindergarten Orientation",
                "Choir Rehearsal",
                "Band Concert",
            )
        )
    if program == 3:
        return town + rng.choice(
            (
                " Invitational",
                " HS",
                " Relays",
                " Classic",
                " Academy",
                " Cup",
                " Middle School",
                " (H)",
                " (A)",
                " Prep",
                " Regional",
            )
        )
    if program == 4:
        return rng.choice(
            (
                who + " & the " + rng.choice(NOUNS),
                town + " Band",
                "The " + rng.choice(PLACES) + " " + rng.choice(NOUNS),
                who + " " + rng.choice(PLACES) + " Trio",
                town + " Brass",
            )
        )
    return rng.choice(
        (
            "Watercolors",
            "Ceramics",
            "Dance",
            "Printmaking",
            "Jazz",
            "Film",
            "Photography",
            "Mosaics",
            "Poetry",
            "Puppets",
            "Theater",
            "Weaving",
        )
    ) + rng.choice(
        (
            " with " + who,
            " at " + town,
            " for Beginners",
            " Workshop",
            " Festival",
            " Showcase",
        )
    )


def holidays(year, rng):
    """Use actual weekdays for floating holidays and vary observed fixed dates."""

    def nth(month, weekday, n):
        start = date(year, month, 1)
        return start + timedelta(days=(weekday - start.weekday()) % 7 + 7 * (n - 1))

    def observed(month, day):
        value = date(year, month, day)
        shift = {5: -1, 6: 1}.get(value.weekday(), 0)
        return value + timedelta(days=shift) if rng.choice((True, False)) else value

    thanksgiving = nth(11, 3, 4)
    return [
        (date(year, 1, 1), "New Year's Day"),
        (nth(1, 0, 3), rng.choice(("Martin Luther King Jr. Day", "MLK Day"))),
        (nth(2, 0, 3), rng.choice(("Presidents' Day", "Washington's Birthday"))),
        (nth(6, 0, 1) - timedelta(days=7), "Memorial Day"),
        (observed(6, 19), "Juneteenth"),
        (observed(7, 4), "Independence Day"),
        (nth(9, 0, 1), "Labor Day"),
        (nth(10, 0, 2), "Indigenous Peoples' Day"),
        (observed(11, 11), "Veterans Day"),
        (thanksgiving, "Thanksgiving Day"),
        (
            thanksgiving + timedelta(days=1),
            rng.choice(("Day After Thanksgiving", "Office Closed")),
        ),
        (observed(12, 25), "Christmas Day"),
        (date(year, 12, 31), "New Year's Eve"),
    ]


def schedule(index):
    rng = random.Random(971004 + index)
    family = FAMILIES[index % 5]
    layout = rng.choice(FAMILIES[:-1]) if family == "photo" else family
    year = rng.randint(2024, 2032)
    program = rng.choice((0, 2)) if layout == "memo" else rng.randrange(len(PROGRAMS))
    holiday = layout == "annual" and rng.random() < 0.55
    heading = "Holiday Schedule" if holiday else PROGRAMS[program]
    if not holiday and layout == "annual" and program == 4:
        heading = "Concert Series"
    organization = place(rng) + rng.choice(
        (
            " Public Schools",
            " City Council",
            " Community Center",
            " Recreation Department",
            " County",
            " District",
        )
    )
    if holiday:
        pairs = holidays(year, rng)
    else:
        count = rng.randint(5, 12 if layout == "flyer" else 15)
        start = date(year, 1, 1)
        span = (date(year + 1, 1, 1) - start).days
        if program == 4 and layout != "annual":
            start, span = date(year, 6, 1), 92
        elif layout == "memo" and program == 2:
            start, span = date(year, 8, 1), 310
        elif layout not in ("annual", "memo") and rng.random() < 0.35:
            start, span = date(year, rng.randint(1, 10), 1), 60
        offsets = (
            sorted(
                rng.sample(range(31, span - 31), count - 2)
                + [rng.randrange(31), span - rng.randint(1, 31)]
            )
            if layout == "annual"
            else sorted(rng.sample(range(span), count))
        )
        if layout != "annual" and rng.random() < 0.35:
            j = rng.randrange(1, count)
            offsets[j] = offsets[j - 1]
        pairs = []
        used = set()
        for offset in offsets:
            name = title(rng, program)
            while name in used:
                name = title(rng, program)
            used.add(name)
            pairs.append((start + timedelta(days=offset), name))
    years = sorted({d.year for d, _ in pairs})
    fmt = rng.choice(
        DATES if len(years) == 1 else [f for f in DATES if "%Y" in f or "%y" in f]
    )
    if layout == "annual" and rng.random() < 0.5:
        fmt = "%A, %B %-d, %Y"
    if layout == "table" and "%A" in fmt:
        fmt = "%a, %b %-d, %Y"
    cancel = rng.randrange(len(pairs)) if not holiday and rng.random() < 0.22 else None
    rows = []
    for i, (day, name) in enumerate(pairs):
        printed = day.strftime(fmt)
        if fmt == "%b. %-d" and rng.random() < 0.5:
            printed = printed.replace(".", "")
        rows.append(
            {
                "date": day.isoformat(),
                "title": name,
                "printed": printed,
                "canceled": i == cancel,
            }
        )
    return {
        "id": f"document-{index + 1:05}",
        "family": family,
        "layout": layout,
        "heading": heading,
        "organization": organization,
        "years": "–".join(map(str, years)),
        "rows": rows,
        "events": [
            {"date": r["date"], "title": r["title"]} for r in rows if not r["canceled"]
        ],
    }


@lru_cache(maxsize=512)
def font(face, size, bold):
    return ImageFont.truetype(
        str(FONTS / (face + (" Bold" if bold else "") + ".ttf")), size
    )


def photograph(page, rng):
    """Simulate a sheet seen at an angle under uneven light and mild defocus."""
    w, h = page.size
    border = rng.uniform(1.10, 1.16)
    tilt = rng.uniform(-0.04, 0.04)
    taper = rng.uniform(-0.035, 0.035)
    coeff = (
        border,
        tilt,
        -(border - 1) * w / 2 - tilt * h / 2,
        -tilt,
        border,
        -(border - 1) * h / 2 + tilt * w / 2,
        taper / w,
        -taper / h,
    )
    paper = page.transform(
        page.size,
        Image.Transform.PERSPECTIVE,
        coeff,
        Image.Resampling.BILINEAR,
        fillcolor=rng.choice(("#634b3c", "#44444a", "#978877")),
    )
    shade = Image.linear_gradient("L").rotate(
        rng.randrange(360), expand=True, fillcolor=120
    )
    shade = (
        ImageOps.fit(shade, (w, h))
        .filter(ImageFilter.GaussianBlur(22))
        .point(lambda x: int(x * 0.45 + 135))
    )
    shadow = Image.new("RGB", page.size, "#241a10")
    return Image.composite(paper, shadow, shade).filter(
        ImageFilter.GaussianBlur(rng.uniform(0.4, 1.25))
    )


def render(doc):
    rng = random.Random(doc["id"])
    layout = doc["layout"]
    rows = doc["rows"]
    w = rng.choice((1050, 1200, 1320))
    columns = 2 if layout == "flyer" and rng.random() < 0.7 else 1
    lines = (len(rows) + columns - 1) // columns
    step = rng.randint(138, 158) if layout == "flyer" else rng.randint(63, 86)
    top = {"memo": 360, "annual": 245, "table": 225, "flyer": 235}[layout]
    h = max(top + lines * step + 155, int(w * rng.uniform(0.95, 1.36)))
    ink, tint = rng.choice(PALETTES)
    paper = rng.choice(("white", "white", "#fffdf5", "#f6f7fa"))
    page = Image.new("RGB", (w, h), tint if layout == "flyer" else paper)
    pen = ImageDraw.Draw(page)
    face = rng.choice(
        ("Arial", "Times New Roman", "Verdana", "Georgia", "Trebuchet MS")
    )
    margin = rng.randint(50, 90)
    width = w - 2 * margin

    def text(value, x, y, limit, size=32, bold=False, color="#20232a"):
        style = font(face, size, bold)
        measured = style.getlength(value)
        if measured > limit:
            style = font(face, max(1, int(size * limit / measured) - 1), bold)
        bounds = pen.textbbox((x, y), value, font=style, anchor="lm")
        if (
            bounds[0] < 0
            or bounds[2] > min(w, x + limit + 6)
            or bounds[1] < 0
            or bounds[3] > h
            or style.size < 10
        ):
            raise ValueError((doc["id"], value, style.size, bounds))
        pen.text((x, y), value, font=style, anchor="lm", fill=color)

    banner = layout == "flyer" or rng.random() < 0.35
    if banner:
        pen.rectangle((0, 0, w, 177), fill=ink)
    accent = "white" if banner else ink
    seal = rng.random() < 0.45
    if seal:
        pen.ellipse((margin, 42, margin + 90, 132), outline=accent, width=4)
        pen.ellipse((margin + 8, 50, margin + 82, 124), outline=accent, width=2)
        text(doc["organization"][0], margin + 29, 85, 42, 43, True, accent)
    inset = 115 if seal else 0
    heading = rng.choice(
        (doc["heading"] + "   " + doc["years"], doc["years"] + " " + doc["heading"])
    )
    first, second = rng.choice(((54, 117), (119, 52)))
    text(
        doc["organization"],
        margin + inset,
        first,
        width - inset,
        rng.randint(25, 36),
        True,
        accent,
    )
    text(
        heading.upper() if rng.random() < 0.5 else heading,
        margin + inset,
        second,
        width - inset,
        rng.randint(40, 51),
        True,
        accent,
    )
    if layout == "memo":
        text(
            rng.choice(
                (
                    "MEMORANDUM     /     For staff and families",
                    "NOTICE   •   Approved by the Board",
                    "Annual Bulletin     /     Important Dates",
                    "OFFICE OF THE DIRECTOR",
                )
            ),
            margin,
            207,
            width,
            27,
            True,
            ink,
        )
        text(
            rng.choice(
                (
                    "Please save these dates. Changes will be posted at the main office.",
                    "Registration is required. Call by 5 PM on the preceding Friday.",
                    "The following dates have been approved for the upcoming year.",
                    "Please check our website for updates and directions to each site.",
                )
            ),
            margin,
            255,
            width,
            26,
        )
        text(
            "Updated "
            + str(rng.randint(1, 12))
            + "/03/"
            + str(int(doc["years"][:4]) - 1),
            margin,
            302,
            width,
            24,
        )
        pen.line((margin, 336, w - margin, 336), fill=ink, width=2)
    reverse = rng.choice((True, False))
    table = layout == "table"
    grid = table or (layout == "annual" and rng.random() < 0.65)
    inline = layout == "memo" and rng.random() < 0.4
    separate = table and rng.random() < 0.5
    split = rng.uniform(0.29, 0.35) if table else 0.46
    end = (0.71 if separate else 0.76) if table else 1
    cut = round((end - split if reverse else split) * width)
    date_x, date_w = (cut, end * width - cut) if reverse else (0, cut)
    name_x, name_w = (0, cut) if reverse else (cut, end * width - cut)
    if grid:
        pen.rectangle((margin, top - 53, w - margin, top), fill=ink)
        text("DATE", margin + date_x + 14, top - 27, date_w - 24, 26, True, "white")
        text("EVENT", margin + name_x + 14, top - 27, name_w - 24, 26, True, "white")
        if separate:
            text(
                "TIME",
                margin + int(width * end) + 8,
                top - 27,
                width * 0.15 - 12,
                22,
                True,
                "white",
            )
            text(
                "SITE",
                margin + int(width * 0.86) + 8,
                top - 27,
                width * 0.14 - 12,
                22,
                True,
                "white",
            )
        elif table:
            text(
                "TIME   /   SITE",
                margin + int(width * end) + 12,
                top - 27,
                width * (1 - end) - 20,
                24,
                True,
                "white",
            )
    for i, row in enumerate(rows):
        y = top + step * (i // columns)
        x = margin + (i % columns) * (width // columns)
        name = row["title"] + ("  [Canceled]" if row["canceled"] else "")
        if inline:
            parts = (name, row["printed"]) if reverse else (row["printed"], name)
            text(
                "•   " + "   —   ".join(parts),
                x + 14,
                y + step // 2,
                width - 28,
                32,
                False,
                ink,
            )
        elif layout == "flyer":
            card = width // columns - 15
            pen.rounded_rectangle(
                (x, y, x + card, y + step - 12), radius=15, fill="white"
            )
            text(row["printed"], x + 20, y + 32, card - 40, 30, True, ink)
            text(name, x + 20, y + 74, card - 40, 34, True)
            text(
                rng.choice(("Main Hall", "West Stage", "Room 12", "Arts Center"))
                + "   •   "
                + rng.choice(("6:00 PM", "10:30 AM", "7 PM")),
                x + 20,
                y + 109,
                card - 40,
                20,
                False,
                ink,
            )
        else:
            if grid:
                pen.rectangle(
                    (x, y, x + width, y + step),
                    fill=tint if i % 2 else paper,
                    outline=ink,
                    width=2,
                )
                pen.line((x + cut, y, x + cut, y + step), fill=ink, width=2)
            mid = y + step // 2
            text(
                row["printed"], x + date_x + 13, mid, date_w - 26, 30, not reverse, ink
            )
            text(name, x + name_x + 13, mid, name_w - 26, 32, reverse)
            if table:
                edge = x + int(width * end)
                pen.line((edge, y, edge, y + step), fill=ink, width=2)
                time = rng.choice(("4:30 PM", "9 AM", "6 PM", "2:15 PM"))
                site = rng.choice(("Gym", "Hall", "Park", "Rink"))
                if separate:
                    divider = x + int(width * 0.86)
                    pen.line((divider, y, divider, y + step), fill=ink, width=2)
                    text(time, edge + 8, mid, divider - edge - 14, 23)
                    text(site, divider + 8, mid, width * 0.14 - 14, 23)
                    continue
                text(
                    time + " / " + site,
                    edge + 12,
                    mid,
                    width * (1 - end) - 20,
                    24,
                )
    pen.line((margin, h - 105, w - margin, h - 105), fill=ink, width=2)
    text(
        f"{rng.randint(10, 900)} {rng.choice(PLACES)} Avenue    •    Information (555) 010-{rng.randrange(100):02}00",
        margin,
        h - 66,
        width,
        22,
        False,
        ink,
    )
    if doc["family"] == "photo":
        page = photograph(page, rng)
    return page


def generate(index):
    doc = schedule(index)
    page = render(doc)
    image = "train/" + doc["id"] + ".jpg"
    page.save(ROOT / image, quality=random.Random(index).randint(75, 95))
    return json.dumps(dict(**doc, image=image, width=page.width, height=page.height))


def main():
    ROOT.parent.mkdir(exist_ok=True)
    if ROOT.exists():
        raise FileExistsError(f"Move {ROOT} before regenerating")
    (ROOT / "train").mkdir(parents=True)
    with (
        TemporaryDirectory(dir=ROOT) as tmp,
        ProcessPoolExecutor(max_workers=6) as pool,
    ):
        path = Path(tmp) / "train.jsonl"
        with path.open("w") as stream:
            for i, line in enumerate(pool.map(generate, range(10000), chunksize=20), 1):
                print(line, file=stream)
                if i % 1000 == 0:
                    print(i, "images", flush=True)
        path.replace(ROOT / "train.jsonl")


if __name__ == "__main__":
    main()
