// Same one-component-per-schema-type pattern as BreadcrumbJsonLd.tsx — the
// `items` rendered here must also appear as real visible text on the page
// (Google ignores/penalizes FAQPage schema with no matching visible content).
export type FaqItem = { question: string; answer: string };

export default function FaqJsonLd({ items }: { items: FaqItem[] }) {
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: { "@type": "Answer", text: item.answer },
    })),
  };

  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />;
}
