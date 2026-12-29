/**
 * Broad climate and building-culture bands. These choose stylisation only (roof shape, planting,
 * street furniture), never facts about a specific address, and never look at a city name.
 */
export type TreeKind = "broad" | "round" | "palm" | "conifer" | "cypress" | "blossom";

export type Region = {
  id: string;
  walls: string[];
  accents: string[];
  roofs: string[];
  /** Relative weights for low buildings. */
  roofMix: { gable: number; hip: number; flat: number };
  roofKind: "barrel" | "slate" | "metal";
  roofPitch: number;
  bay: number;
  shutters: number;
  balconies: number;
  flowerBoxes: number;
  awnings: number;
  acUnits: number;
  climbers: number;
  waterTanks: number;
  chimneys: number;
  shopChance: number;
  awningColors: string[];
  trees: Array<[TreeKind, number]>;
  leaf: string[];
  streetTrees: number;
  poles: boolean;
  lamp: "lampPost" | "lampLantern";
  parked: Array<[string, number]>;
  street: Array<[string, number]>;
  paving: string;
  asphalt: string;
  lawn: string;
  dry: string;
};

const BASE: Region = {
  id: "temperate",
  walls: ["#EAD9BC", "#E3C9A6", "#D9D2BE", "#E8D3C0", "#CFD6C4", "#D7BFA4", "#E9DFCB"],
  accents: ["#5F7F6C", "#4E6E7E", "#8C5A44", "#3F5E5A", "#7A6A58"],
  roofs: ["#C4613F", "#B5563A", "#A85B45", "#8E5A4A", "#7C6A62"],
  roofMix: { gable: 0.5, hip: 0.35, flat: 0.15 },
  roofKind: "barrel",
  roofPitch: 0.62,
  bay: 2.9,
  shutters: 0.4,
  balconies: 0.15,
  flowerBoxes: 0.25,
  awnings: 0.3,
  acUnits: 0.02,
  climbers: 0.08,
  waterTanks: 0,
  chimneys: 0.6,
  shopChance: 0.12,
  awningColors: ["#C9563F", "#5E8F86", "#D9A441", "#54749A"],
  trees: [["broad", 0.55], ["round", 0.35], ["conifer", 0.1]],
  leaf: ["#8DB83F", "#7FAE3C", "#9BC04A", "#6FA03A"],
  streetTrees: 0.55,
  poles: false,
  lamp: "lampPost",
  parked: [["car", 0.4], ["bicycle", 0.25]],
  street: [["bench", 0.3], ["bin", 0.25], ["planter", 0.35], ["bollard", 0.2]],
  paving: "#CDBFAC",
  asphalt: "#9C938C",
  lawn: "#A3BD68",
  dry: "#C9BC8A",
};

const make = (id: string, patch: Partial<Region>): Region => ({ ...BASE, id, ...patch });

export const REGIONS = {
  tropicalAsia: make("tropical-asia", {
    walls: ["#8FB0A4", "#E3B878", "#EACB8E", "#D9A98C", "#A9BFB2", "#EBDCC0", "#E5C3AE", "#7FA39C"],
    accents: ["#3F6B5C", "#4A7A6B", "#2F5D57", "#8A5638", "#4D7F86"],
    roofs: ["#D8683E", "#CC5B36", "#DD7A4A", "#C2522F"],
    roofMix: { gable: 0.55, hip: 0.12, flat: 0.33 },
    bay: 2.5,
    shutters: 0.72,
    balconies: 0.42,
    flowerBoxes: 0.3,
    awnings: 0.62,
    acUnits: 0.16,
    climbers: 0.28,
    waterTanks: 0.6,
    chimneys: 0,
    shopChance: 0.3,
    awningColors: ["#6FA69A", "#5B8F9C", "#D9713F", "#7FA66A"],
    trees: [["broad", 0.66], ["palm", 0.22], ["round", 0.12]],
    leaf: ["#8FBF35", "#7DB03A", "#A3C940", "#6BA336"],
    streetTrees: 0.75,
    poles: true,
    parked: [["scooter", 0.85], ["bicycle", 0.1]],
    street: [["stoolSet", 0.45], ["planter", 0.75], ["bin", 0.12], ["bench", 0.08]],
    asphalt: "#A0968F",
    lawn: "#A0BE60",
  }),
  eastAsia: make("east-asia", {
    walls: ["#E9E1D0", "#D8CDBA", "#C9CEC9", "#E6D2BC", "#BFC9C8", "#D3BFA8", "#EFE8DA"],
    accents: ["#4F6470", "#6B5344", "#3E5B5B", "#7B7064"],
    roofs: ["#5E6E7C", "#6B7A80", "#7A5E52", "#4F6273", "#8A6A58"],
    roofMix: { gable: 0.4, hip: 0.3, flat: 0.3 },
    roofPitch: 0.5,
    bay: 2.6,
    shutters: 0.08,
    balconies: 0.45,
    awnings: 0.4,
    acUnits: 0.22,
    climbers: 0.05,
    chimneys: 0,
    shopChance: 0.22,
    awningColors: ["#C44E3E", "#4E6F8E", "#E0A33E", "#5F8F6E"],
    trees: [["round", 0.4], ["broad", 0.3], ["blossom", 0.2], ["conifer", 0.1]],
    streetTrees: 0.5,
    poles: true,
    parked: [["bicycle", 0.6], ["car", 0.3], ["scooter", 0.1]],
    street: [["vending", 0.3], ["planter", 0.55], ["bollard", 0.3], ["postbox", 0.12]],
    asphalt: "#8F8D8E",
    paving: "#CBC3B6",
  }),
  southAsia: make("south-asia", {
    walls: ["#E8B98A", "#E9D2A6", "#D99A82", "#A9C4C0", "#EBDDBF", "#D9A6A0", "#9DB6C6"],
    accents: ["#3F7470", "#9A5A36", "#4F6A92", "#7A4A5E"],
    roofs: ["#BF6B45", "#A9674B", "#C98A5C"],
    roofMix: { gable: 0.12, hip: 0.08, flat: 0.8 },
    bay: 2.6,
    shutters: 0.45,
    balconies: 0.5,
    awnings: 0.5,
    acUnits: 0.12,
    waterTanks: 0.7,
    chimneys: 0,
    climbers: 0.15,
    shopChance: 0.3,
    awningColors: ["#D88A3A", "#4F8F8A", "#B8483F", "#6A7FB0"],
    trees: [["broad", 0.7], ["palm", 0.2], ["round", 0.1]],
    poles: true,
    parked: [["scooter", 0.6], ["bicycle", 0.3], ["car", 0.1]],
    street: [["planter", 0.5], ["stoolSet", 0.25], ["bench", 0.12]],
    asphalt: "#A49A8E",
    paving: "#CDB99B",
  }),
  arid: make("arid", {
    walls: ["#DDA27C", "#E2B58C", "#D79A78", "#E9C9A0", "#CF8F6F", "#E8D2B0"],
    accents: ["#2F7F7C", "#3F6FA0", "#7A4E34", "#4E8A6E"],
    roofs: ["#C27A55", "#4F8A6E", "#B56E4C"],
    roofMix: { gable: 0.02, hip: 0.08, flat: 0.9 },
    bay: 3.2,
    shutters: 0.35,
    balconies: 0.14,
    awnings: 0.45,
    acUnits: 0.1,
    waterTanks: 0.35,
    chimneys: 0,
    climbers: 0.22,
    shopChance: 0.3,
    awningColors: ["#C9713F", "#3F8583", "#D9A441", "#A8483C"],
    trees: [["palm", 0.65], ["round", 0.25], ["cypress", 0.1]],
    leaf: ["#8AA84A", "#7C9C46", "#9DB258"],
    streetTrees: 0.4,
    lamp: "lampLantern",
    parked: [["scooter", 0.4], ["bicycle", 0.3], ["car", 0.2]],
    street: [["planter", 0.75], ["bench", 0.18], ["stoolSet", 0.2]],
    paving: "#D6B692",
    asphalt: "#B09A86",
    lawn: "#A9B765",
    dry: "#DDBE8E",
  }),
  mediterranean: make("mediterranean", {
    walls: ["#F0D9A8", "#EBC48E", "#F1E6CF", "#E8B596", "#DDA383", "#EFD3BF", "#C9D4D0"],
    accents: ["#3F7364", "#3E6E8C", "#7D5A3E", "#4F8272"],
    roofs: ["#D0703F", "#C6633A", "#D98150", "#BC5B37"],
    roofMix: { gable: 0.42, hip: 0.42, flat: 0.16 },
    roofPitch: 0.46,
    bay: 2.8,
    shutters: 0.85,
    balconies: 0.42,
    flowerBoxes: 0.4,
    awnings: 0.45,
    climbers: 0.24,
    chimneys: 0.35,
    shopChance: 0.2,
    awningColors: ["#C9563F", "#4F8A78", "#E0A642", "#4E769C"],
    trees: [["round", 0.4], ["broad", 0.25], ["cypress", 0.2], ["palm", 0.15]],
    lamp: "lampLantern",
    parked: [["scooter", 0.35], ["car", 0.35], ["bicycle", 0.15]],
    street: [["cafeSet", 0.35], ["planter", 0.6], ["bench", 0.25], ["bin", 0.15]],
    paving: "#DBCBB2",
    asphalt: "#ABA098",
    lawn: "#ABB96C",
  }),
  aegean: make("aegean", {
    walls: ["#FBF6EA", "#F7F0E2", "#FFFAF0", "#F3EADB", "#F6E7D4"],
    accents: ["#2F6FAE", "#3C82BC", "#2A5F98", "#4C8F9C"],
    roofs: ["#3C7FBA", "#F3EADB", "#D98150"],
    roofMix: { gable: 0.04, hip: 0.08, flat: 0.88 },
    roofPitch: 0.4,
    bay: 2.9,
    shutters: 0.7,
    balconies: 0.25,
    flowerBoxes: 0.35,
    awnings: 0.3,
    climbers: 0.42,
    chimneys: 0,
    shopChance: 0.2,
    awningColors: ["#3F7FB6", "#E9DFCB", "#5B9CB0"],
    trees: [["cypress", 0.35], ["round", 0.4], ["palm", 0.25]],
    lamp: "lampLantern",
    parked: [["scooter", 0.5], ["bicycle", 0.1]],
    street: [["cafeSet", 0.35], ["planter", 0.75], ["bench", 0.25]],
    paving: "#E6DAC4",
    asphalt: "#B9AFA3",
    lawn: "#B4BA78",
    dry: "#D8C698",
  }),
  alpine: make("alpine", {
    walls: ["#F1E7D3", "#E9D9BC", "#F3ECDF", "#D9B78C", "#E6CDA6", "#C9986A"],
    accents: ["#7A4A2E", "#5E7F54", "#8E3F32", "#6B4B36"],
    roofs: ["#8A5B45", "#7B5546", "#6F5F58", "#9A6448", "#655C5C"],
    roofMix: { gable: 0.86, hip: 0.12, flat: 0.02 },
    roofKind: "slate",
    roofPitch: 0.66,
    bay: 3,
    shutters: 0.85,
    balconies: 0.5,
    flowerBoxes: 0.7,
    awnings: 0.2,
    chimneys: 0.9,
    climbers: 0.05,
    awningColors: ["#A8483C", "#5F7F54", "#C9A05A"],
    trees: [["conifer", 0.72], ["broad", 0.18], ["round", 0.1]],
    leaf: ["#7FAE4A", "#6E9F44", "#8FB955"],
    streetTrees: 0.35,
    lamp: "lampLantern",
    parked: [["car", 0.45], ["bicycle", 0.2]],
    street: [["bench", 0.45], ["planter", 0.45], ["bin", 0.15]],
    paving: "#CFC5B5",
    asphalt: "#9D9793",
    lawn: "#A2BE6C",
    dry: "#B4B87C",
  }),
  northern: make("northern", {
    walls: ["#C97A55", "#D9A066", "#B96A4E", "#E8D8BE", "#C9BFA8", "#D8876A", "#A9B7B4", "#E3C58E"],
    accents: ["#F2E8D8", "#3F5F58", "#33506B", "#7E3F36"],
    roofs: ["#A8543C", "#6A6A70", "#8E4F40", "#5C6068", "#B0603F"],
    roofMix: { gable: 0.62, hip: 0.25, flat: 0.13 },
    roofPitch: 0.8,
    bay: 2.6,
    shutters: 0.12,
    chimneys: 0.8,
    parked: [["bicycle", 0.6], ["car", 0.35]],
    trees: [["broad", 0.55], ["round", 0.3], ["conifer", 0.15]],
    asphalt: "#98928F",
  }),
  northAmerica: make("north-america", {
    walls: ["#B86B50", "#A85F4A", "#D8C3A2", "#C98E6C", "#E4D6BE", "#9C8F86", "#C7A98A", "#8F5F50"],
    accents: ["#3E5B4E", "#33465E", "#6E3A32", "#E9DFCB"],
    roofs: ["#7D6A62", "#6A6C72", "#94604A", "#7A7468"],
    roofMix: { gable: 0.55, hip: 0.3, flat: 0.15 },
    roofKind: "slate",
    bay: 2.8,
    shutters: 0.2,
    balconies: 0.06,
    awnings: 0.45,
    acUnits: 0.1,
    waterTanks: 0.3,
    chimneys: 0.5,
    shopChance: 0.18,
    awningColors: ["#A8403A", "#3F6B54", "#3E5C86", "#D9A441"],
    parked: [["car", 0.72], ["taxi", 0.12], ["bicycle", 0.1]],
    street: [["hydrant", 0.32], ["postbox", 0.16], ["bin", 0.3], ["bench", 0.2], ["planter", 0.2]],
    asphalt: "#8E8A89",
    paving: "#CFC6B8",
  }),
  /** High desert: pine and juniper on pale dry ground. */
  plateau: make("plateau", {
    walls: ["#A58463", "#B89B78", "#8E7259", "#C4AC8A"],
    roofs: ["#6E665E", "#7A6D60"],
    roofKind: "slate",
    trees: [["conifer", 0.72], ["round", 0.28]],
    leaf: ["#7F8F58", "#8B9A62", "#75864F"],
    streetTrees: 0.3,
    parked: [["car", 0.3]],
    street: [["bench", 0.3], ["bin", 0.2]],
    lawn: "#B3AD78",
    dry: "#D3C19A",
    paving: "#CDBFA6",
  }),
  latin: make("latin", {
    walls: ["#E9B24E", "#D9805C", "#7FB0AE", "#EBD9B4", "#E39A86", "#A8C08A", "#6F9FBF", "#F0E3C8"],
    accents: ["#2F6E86", "#7A4A2E", "#3F7A5C", "#9A3F3A"],
    roofs: ["#C2623C", "#B5573A", "#CC7448"],
    roofMix: { gable: 0.42, hip: 0.28, flat: 0.3 },
    roofPitch: 0.48,
    bay: 2.7,
    shutters: 0.5,
    balconies: 0.42,
    flowerBoxes: 0.4,
    awnings: 0.35,
    waterTanks: 0.45,
    climbers: 0.2,
    chimneys: 0.05,
    shopChance: 0.22,
    trees: [["broad", 0.5], ["palm", 0.25], ["round", 0.25]],
    poles: true,
    parked: [["car", 0.4], ["scooter", 0.3]],
    street: [["planter", 0.55], ["bench", 0.3], ["bin", 0.12]],
    paving: "#D2C0A2",
  }),
  africa: make("africa", {
    walls: ["#E4B27E", "#D9946A", "#EBD6AE", "#9FBBA8", "#E0A98F", "#C9BFA0"],
    accents: ["#3F7470", "#8A5232", "#4E6E9A"],
    roofs: ["#B5603F", "#8E7468", "#C27A50"],
    roofMix: { gable: 0.4, hip: 0.35, flat: 0.25 },
    roofKind: "metal",
    roofPitch: 0.4,
    bay: 2.8,
    shutters: 0.35,
    waterTanks: 0.45,
    chimneys: 0,
    climbers: 0.16,
    shopChance: 0.24,
    trees: [["broad", 0.6], ["palm", 0.25], ["round", 0.15]],
    poles: true,
    parked: [["car", 0.3], ["scooter", 0.35], ["bicycle", 0.15]],
    street: [["planter", 0.45], ["stoolSet", 0.25], ["bench", 0.15]],
    paving: "#D2B48C",
    dry: "#D3B27C",
  }),
  oceania: make("oceania", {
    roofKind: "metal",
    roofMix: { gable: 0.4, hip: 0.5, flat: 0.1 },
    bay: 3,
    parked: [["car", 0.6], ["bicycle", 0.15]],
    trees: [["broad", 0.6], ["round", 0.2], ["palm", 0.2]],
  }),
  temperate: BASE,
} satisfies Record<string, Region>;

export function regionFor(lat: number, lon: number, elevation: number): Region {
  const inBox = (a: number, b: number, c: number, d: number) => lat >= a && lat <= b && lon >= c && lon <= d;
  if (inBox(36.2, 37.8, 24.2, 26.4)) return REGIONS.aegean;
  if (inBox(43.5, 48.5, 5.5, 17) && elevation > 550) return REGIONS.alpine;
  if (inBox(24, 46, 120, 146) || inBox(30, 46, 105, 120)) return REGIONS.eastAsia;
  if (inBox(-11, 30, 92, 141)) return REGIONS.tropicalAsia;
  if (inBox(5, 36, 66, 92)) return REGIONS.southAsia;
  if (inBox(14, 36.2, -18, 66)) return REGIONS.arid;
  if (inBox(35, 45.5, -10, 37)) return REGIONS.mediterranean;
  if (inBox(-35, 14, -20, 52)) return REGIONS.africa;
  if (inBox(-48, -10, 110, 180)) return REGIONS.oceania;
  if (inBox(-56, 30, -118, -34)) return REGIONS.latin;
  if (inBox(24, 72, -170, -52)) return REGIONS.northAmerica;
  if (lat > 49.5) return REGIONS.northern;
  if (elevation > 1100 && Math.abs(lat) > 35) return REGIONS.alpine;
  return BASE;
}
