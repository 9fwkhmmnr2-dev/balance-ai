import { redirect } from "next/navigation";

export default function CurrencyQuotesPage() {
  redirect("/conversor?section=cotizaciones");
}
