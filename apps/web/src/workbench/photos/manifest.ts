interface PhotoSource {
  readonly url: string;
  readonly width: number;
  readonly height: number;
}

interface Photo {
  readonly id: string;
  readonly alt: string;
  readonly caption: string;
  readonly date: string;
  readonly width: number;
  readonly height: number;
  readonly photographer: string;
  readonly unsplash: string;
  readonly thumb: PhotoSource;
  readonly display: PhotoSource;
  readonly zoom: PhotoSource;
}

function source(url: URL, width: number, height: number): PhotoSource {
  return { url: url.href, width, height };
}

/** Local workbench photos with natural dimensions and three responsive sources. */
export const photos = {
  "1001": {
    id: "1001",
    alt: "A parent carrying a child along a beach path",
    caption: "Beach with Dad",
    date: "2025-08-03",
    photographer: "Danielle MacInnes",
    unsplash: "https://unsplash.com/photos/1DkWWN1dr-s",
    width: 2400,
    height: 1600,
    thumb: source(new URL("./1001-thumb.webp", import.meta.url), 320, 213),
    display: source(new URL("./1001-display.webp", import.meta.url), 1280, 853),
    zoom: source(new URL("./1001-zoom.webp", import.meta.url), 2400, 1600),
  },
  "1011": {
    id: "1011",
    alt: "A person paddling a canoe across a turquoise lake",
    caption: "Lake day",
    date: "2025-08-09",
    photographer: "Roberto Nickson",
    unsplash: "https://unsplash.com/photos/7BjmDICVloE",
    width: 2400,
    height: 1600,
    thumb: source(new URL("./1011-thumb.webp", import.meta.url), 320, 213),
    display: source(new URL("./1011-display.webp", import.meta.url), 1280, 853),
    zoom: source(new URL("./1011-zoom.webp", import.meta.url), 2400, 1600),
  },
  "1035": {
    id: "1035",
    alt: "A person standing before a waterfall and a rainbow",
    caption: "Under the rainbow",
    date: "2025-08-10",
    photographer: "Jared Erondu",
    unsplash: "https://unsplash.com/photos/j4PaE7E2_Ws",
    width: 2400,
    height: 1600,
    thumb: source(new URL("./1035-thumb.webp", import.meta.url), 320, 213),
    display: source(new URL("./1035-display.webp", import.meta.url), 1280, 854),
    zoom: source(new URL("./1035-zoom.webp", import.meta.url), 2400, 1600),
  },
  "1051": {
    id: "1051",
    alt: "A wooden dock stretching into a mountain lake",
    caption: "The quiet dock",
    date: "2025-08-16",
    photographer: "Ales Krivec",
    unsplash: "https://unsplash.com/photos/HkTMcmlMOUQ",
    width: 2400,
    height: 1590,
    thumb: source(new URL("./1051-thumb.webp", import.meta.url), 320, 212),
    display: source(new URL("./1051-display.webp", import.meta.url), 1280, 848),
    zoom: source(new URL("./1051-zoom.webp", import.meta.url), 2400, 1590),
  },
  "1066": {
    id: "1066",
    alt: "A baby lying on a blanket",
    caption: "Sunday morning",
    date: "2025-09-07",
    photographer: "Giu Vicente",
    unsplash: "https://unsplash.com/photos/Bi4szXGcCAM",
    width: 2400,
    height: 1594,
    thumb: source(new URL("./1066-thumb.webp", import.meta.url), 320, 213),
    display: source(new URL("./1066-display.webp", import.meta.url), 1280, 850),
    zoom: source(new URL("./1066-zoom.webp", import.meta.url), 2400, 1594),
  },
  "429": {
    id: "429",
    alt: "A cup full of raspberries",
    caption: "Fresh raspberries",
    date: "2025-07-19",
    photographer: "Glen Carrie",
    unsplash: "https://unsplash.com/photos/FjjUVn_KHLU",
    width: 2400,
    height: 1350,
    thumb: source(new URL("./429-thumb.webp", import.meta.url), 320, 180),
    display: source(new URL("./429-display.webp", import.meta.url), 1280, 720),
    zoom: source(new URL("./429-zoom.webp", import.meta.url), 2400, 1350),
  },
  "549": {
    id: "549",
    alt: "A road winding along the coast at dusk",
    caption: "The coastal road",
    date: "2025-08-23",
    photographer: "Artur Pokusin",
    unsplash: "https://unsplash.com/photos/paNkUbhQj3Q",
    width: 2400,
    height: 1600,
    thumb: source(new URL("./549-thumb.webp", import.meta.url), 320, 213),
    display: source(new URL("./549-display.webp", import.meta.url), 1280, 853),
    zoom: source(new URL("./549-zoom.webp", import.meta.url), 2400, 1600),
  },
  "674": {
    id: "674",
    alt: "Cupped hands holding blueberries",
    caption: "Berry picking",
    date: "2025-07-26",
    photographer: "Maja Petric",
    unsplash: "https://unsplash.com/photos/vGQ49l9I4EE",
    width: 2400,
    height: 1600,
    thumb: source(new URL("./674-thumb.webp", import.meta.url), 320, 213),
    display: source(new URL("./674-display.webp", import.meta.url), 1280, 853),
    zoom: source(new URL("./674-zoom.webp", import.meta.url), 2400, 1600),
  },
  "695": {
    id: "695",
    alt: "People in a golden field at sunset",
    caption: "Golden hour",
    date: "2025-09-13",
    photographer: "Jordan McQueen",
    unsplash: "https://unsplash.com/photos/1vsFPX_DLTM",
    width: 2400,
    height: 1600,
    thumb: source(new URL("./695-thumb.webp", import.meta.url), 320, 213),
    display: source(new URL("./695-display.webp", import.meta.url), 1280, 853),
    zoom: source(new URL("./695-zoom.webp", import.meta.url), 2400, 1600),
  },
  "699": {
    id: "699",
    alt: "A shepherd and sheep on green hills",
    caption: "Over the green hills",
    date: "2025-09-20",
    photographer: "Biegun Wschodni",
    unsplash: "https://unsplash.com/photos/vD3L-rN_qNw",
    width: 2400,
    height: 1346,
    thumb: source(new URL("./699-thumb.webp", import.meta.url), 320, 180),
    display: source(new URL("./699-display.webp", import.meta.url), 1280, 718),
    zoom: source(new URL("./699-zoom.webp", import.meta.url), 2400, 1346),
  },
  "806": {
    id: "806",
    alt: "A rocky peak rising above a pine forest",
    caption: "Above the pines",
    date: "2025-10-04",
    photographer: "Giovanni Corte",
    unsplash: "https://unsplash.com/photos/n9SLYuyyZhQ",
    width: 1800,
    height: 2400,
    thumb: source(new URL("./806-thumb.webp", import.meta.url), 240, 320),
    display: source(new URL("./806-display.webp", import.meta.url), 960, 1280),
    zoom: source(new URL("./806-zoom.webp", import.meta.url), 1800, 2400),
  },
  "837": {
    id: "837",
    alt: "An English bulldog looking to the side",
    caption: "Biscuit",
    date: "2025-11-30",
    photographer: "Yamon  Figurs",
    unsplash: "https://unsplash.com/photos/2zlxFmByClI",
    width: 2400,
    height: 1600,
    thumb: source(new URL("./837-thumb.webp", import.meta.url), 320, 213),
    display: source(new URL("./837-display.webp", import.meta.url), 1280, 853),
    zoom: source(new URL("./837-zoom.webp", import.meta.url), 2400, 1600),
  },
  "870": {
    id: "870",
    alt: "A lighthouse at dusk",
    caption: "Last light",
    date: "2025-10-18",
    photographer: "Joshua Hibbert",
    unsplash: "https://unsplash.com/photos/Pn6iimgM-wo",
    width: 1606,
    height: 2400,
    thumb: source(new URL("./870-thumb.webp", import.meta.url), 214, 320),
    display: source(new URL("./870-display.webp", import.meta.url), 856, 1280),
    zoom: source(new URL("./870-zoom.webp", import.meta.url), 1606, 2400),
  },
  "873": {
    id: "873",
    alt: "Mountains reflected in a turquoise lake",
    caption: "Mountain reflections",
    date: "2025-10-25",
    photographer: "Daniel Roe",
    unsplash: "https://unsplash.com/photos/lpjb_UMOyx8",
    width: 1600,
    height: 2400,
    thumb: source(new URL("./873-thumb.webp", import.meta.url), 213, 320),
    display: source(new URL("./873-display.webp", import.meta.url), 853, 1280),
    zoom: source(new URL("./873-zoom.webp", import.meta.url), 1600, 2400),
  },
} satisfies Record<string, Photo>;
