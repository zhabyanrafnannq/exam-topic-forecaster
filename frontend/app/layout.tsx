import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Exam Topic Forecaster — Prediksi Bab Soal UTS/UAS",
  description:
    "Unggah bank soal dan silabus, dapatkan prediksi statistik bab yang paling berpeluang keluar, lengkap dengan matriks tren dan rencana belajar.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id">
      <body>{children}</body>
    </html>
  );
}
