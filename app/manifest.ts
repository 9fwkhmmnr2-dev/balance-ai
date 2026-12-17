import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "FINANCE.TRACK",
    short_name: "FINANCE.TRACK",
    description: "Entendé tu dinero.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#09090B",
    theme_color: "#09090B",
    lang: "es",
    icons: [
      { src: "/finance-track-icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/finance-track-logo.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }
    ]
  };
}