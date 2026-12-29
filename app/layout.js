import "./globals.css";

export const metadata = {
  title: "Ham Radio Inventory",
  description: "A photo-first equipment catalog and visual storage finder.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
