import type { TariffCategory } from "@/lib/electricityTariff";
import jamilSite from "@/assets/proposal/jamil-site.jpg.asset.json";
import jamilPanels from "@/assets/proposal/jamil-panels.jpg.asset.json";
import fazalSite from "@/assets/proposal/fazal-site.jpg.asset.json";
import fazalPanels from "@/assets/proposal/fazal-panels.jpg.asset.json";
import fatimaSite from "@/assets/proposal/fatima-site.jpg.asset.json";
import fatimaPanels from "@/assets/proposal/fatima-panels.jpg.asset.json";
import homeSite from "@/assets/proposal/home-site.jpg.asset.json";
import homePanels from "@/assets/proposal/home-panels.jpg.asset.json";
import tubewell from "@/assets/proposal/solar-tubewell.jpg.asset.json";

// Optimized deployment copies keep independent Hostinger printing self-contained.
const localPhoto = (asset: { original_filename: string }) => `/portfolio/proposal/${asset.original_filename.replace(/\.jpg$/, ".webp")}`;

/** Genuine installation photographs extracted from the supplied company portfolio. */
export const proposalProjects = [
  { title: "Jamil Flour Mill", place: "Bhakkar", capacity: "1.2 Megawatts", photos: [localPhoto(jamilSite), localPhoto(jamilPanels)] },
  { title: "Fazal Kareem Flour Mill", place: "Behal, Bhakkar", capacity: "421 kW", photos: [localPhoto(fazalSite), localPhoto(fazalPanels)] },
  { title: "Fatima Medical Complex", place: "Bhakkar", capacity: "100 kW", photos: [localPhoto(fatimaSite), localPhoto(fatimaPanels)] },
  { title: "Mr. Jhanzab Niazi's Home", place: "Bhakkar", capacity: "15 kW On-Grid", photos: [localPhoto(homeSite), localPhoto(homePanels)] },
];

export function proposalCoverImage(category: TariffCategory) {
  if (category === "agricultural") return { url: localPhoto(tubewell), subject: "Solar-powered agricultural tube-well", illustrative: true };
  if (category === "commercial" || category === "industrial") return { url: localPhoto(jamilSite), subject: "Solar installation at Jamil Flour Mill", illustrative: false };
  return { url: localPhoto(homeSite), subject: "Solar installation at Mr. Jhanzab Niazi's home", illustrative: false };
}