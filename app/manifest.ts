import type { MetadataRoute } from "next";

// Makes OASIS installable: "Install OASIS" in Edge/Chrome on Windows and Mac,
// "Add to Home Screen" on Android and iPhone. Same site, same logins and data.
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/dashboard",
    name: "OASIS School Management",
    short_name: "OASIS",
    description: "Run your school - students, attendance, fees, staff and parents - from one app.",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    display_override: ["window-controls-overlay", "standalone"],
    background_color: "#ffffff",
    theme_color: "#5457c4",
    orientation: "any",
    categories: ["education", "productivity"],
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Dashboard", url: "/dashboard", icons: [{ src: "/icon-192.png", sizes: "192x192" }] },
      { name: "Students", url: "/dashboard/students", icons: [{ src: "/icon-192.png", sizes: "192x192" }] },
      { name: "Import students & parents", url: "/dashboard/setup/import", icons: [{ src: "/icon-192.png", sizes: "192x192" }] },
      { name: "OASIS console (developers)", url: "/portal/dashboard", icons: [{ src: "/icon-192.png", sizes: "192x192" }] },
    ],
  };
}
