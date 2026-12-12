import type { Metadata, Viewport } from "next";
import "@/styles/blocks.css";
import "@/styles/dashicons.css";
import "@/styles/globals.css";
import "@/styles/site.css";
import "@/styles/auth.css";
import { AuthProvider } from "@/lib/auth/AuthProvider";
import { RegisterServiceWorker } from "@/components/pwa/RegisterServiceWorker";

export const metadata: Metadata = {
  title: "OASIS | School Management System Uganda",
  description:
    "OASIS is Uganda's complete cloud-based school management system, built by Swivel Technologies for primary, secondary, international, nursery, vocational, faith-based, private and government schools.",
  applicationName: "OASIS",
  icons: {
    icon: [
      { url: "/favicon-48.png", sizes: "48x48", type: "image/png" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180" }],
  },
  appleWebApp: { capable: true, title: "OASIS", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  themeColor: "#5457c4",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en-UG">
      <body className="wp-site-blocks wp-custom-logo wp-embed-responsive wp-theme-arbor mega-menu-max-mega-menu-1 block-theme">
        <a className="skip-link screen-reader-text" id="wp-skip-link" href="#main-content">
          Skip to content
        </a>
        <AuthProvider>{children}</AuthProvider>
        <RegisterServiceWorker />
      </body>
    </html>
  );
}
