import type { Metadata } from "next";
import PrintCards from "@/components/PrintCards";

export const metadata: Metadata = { title: "Kaartjes printen · Beurs Shop" };

// Care card fronts for shop items: size, Quinbook item name, QR with the iSku.
// A simple page for now; later a Sherlocked OS feature.
export default function PrintPage() {
  return <PrintCards />;
}
