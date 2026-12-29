import './globals.css';

export const metadata = {
  title: 'Huerta Hogar | Electrodomésticos y Línea Blanca en Argentina',
  description:
    'Heladeras, lavarropas, cocinas, aires acondicionados y TVs con precio contado/transferencia y envíos a todo el país.',
  manifest: '/manifest.json',
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }) {
  return (
    <html lang="es-AR" className="overflow-x-clip">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@600;700;800&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="min-h-screen w-full max-w-full overflow-x-clip bg-[#F7F8FA] text-[#0F172A] antialiased">
        {children}
      </body>
    </html>
  );
}
