import "@fontsource-variable/manrope";
import "@fontsource/ibm-plex-sans-arabic/arabic-400.css";
import "@fontsource/ibm-plex-sans-arabic/arabic-600.css";
import "@fontsource/ibm-plex-sans-arabic/arabic-700.css";
import "./style.css";
export const metadata = {
  title: "مدى | Mada ROM",
  description: "قياس مدى حركة الطرف العلوي ومتابعة الجلسات",
  robots: { index: false, follow: false },
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl">
      <body>
        {children}
        <noscript>
          يتطلب القياس المباشر تشغيل جافاسكربت. Enable JavaScript to measure
          range of motion.
        </noscript>
      </body>
    </html>
  );
}
