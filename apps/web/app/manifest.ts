import type { MetadataRoute } from "next";

/** Laurel-700 — the Home Screen tile, the splash, and the browser chrome. */
const BRAND = "#1f5138";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "LAURUS",
    short_name: "LAURUS",
    description: "Less paperwork. More wins.",
    start_url: "/",
    display: "standalone",
    background_color: BRAND,
    theme_color: BRAND,
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
