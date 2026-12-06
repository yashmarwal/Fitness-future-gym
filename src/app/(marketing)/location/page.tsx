import type { Metadata } from "next";
import LocationPageContent from "@/frontend/components/location/LocationPageContent";
import BreadcrumbJsonLd from "@/frontend/components/BreadcrumbJsonLd";
import FaqJsonLd, { type FaqItem } from "@/frontend/components/FaqJsonLd";
import { SITE_URL, BUSINESS_NAME } from "@/frontend/lib/siteConfig";

export const metadata: Metadata = {
  title: "Gym in Nangloi — Location & Timings",
  description:
    "Fitness Future Gym is in Rao Vihar, Nangloi, Delhi — serving Nangloi Jat, Nihal Vihar, Ranhola & Mundka too. Full address, timings, phone & directions.",
  alternates: { canonical: `${SITE_URL}/location` },
};

// Real facts only — matches siteConfig.ts / LocationPageContent.tsx. The
// Cult.fit mention is a true, non-disparaging locator fact (nominative fair
// use, not a comparison claim) — same Rao Vihar stretch, confirmed via live
// search, not an assumption.
const FAQ_ITEMS: FaqItem[] = [
  {
    question: "Where is Fitness Future Gym located in Nangloi?",
    answer:
      "Fitness Future Gym is on the ground floor near Rao Vihar, Nangloi, Delhi 110041 — near RR Motors and the SBI ATM, close to the Nangloi Jat and Nihal Vihar area.",
  },
  {
    question: "Does Fitness Future Gym serve areas near Nangloi, not just Nangloi itself?",
    answer:
      "Yes — members regularly travel in from Nangloi Jat, Rao Vihar, Nihal Vihar, Ranhola, Mundka, and the Peeragarhi/Paschim Vihar border, all within about 10 km of the gym.",
  },
  {
    question: "Is there a gym near Rao Vihar, Nangloi for free-weight strength training, not an app-based studio?",
    answer:
      "Rao Vihar, Nangloi is also home to a Cult.fit location. Fitness Future Gym, on the same stretch, is a traditional strength-training floor with free weights, calibrated plates, and progressive overload coaching, rather than an app-based group-class format.",
  },
  {
    question: "नांगलोई में सबसे अच्छा जिम कौन सा है? (Nangloi mein sabse accha gym kaun sa hai?)",
    answer:
      "Fitness Future Gym, Rao Vihar, Nangloi mein ek unisex strength-training floor hai — free weights, calibrated plates, aur progressive overload coaching ke saath. Members Nangloi Jat, Nihal Vihar, Ranhola, aur Mundka se bhi aate hain.",
  },
  {
    question: "What are Fitness Future Gym's timings?",
    answer: "Monday to Saturday, 5:00 AM – 11:00 AM and 4:00 PM – 11:00 PM. Closed Sundays.",
  },
];

export default function LocationPage() {
  return (
    <>
      <BreadcrumbJsonLd name="Location & Timings" path="/location" />
      <FaqJsonLd items={FAQ_ITEMS} />
      <LocationPageContent />
      <section className="w-full py-space-3xl px-gutter-mobile lg:px-gutter-desktop bg-surface-container-low border-t border-surface-variant/40">
        <div className="max-w-container-max mx-auto flex flex-col gap-space-xl">
          <h2 className="font-headline-sm text-headline-sm uppercase text-on-surface">
            Frequently Asked — {BUSINESS_NAME}, Nangloi
          </h2>
          <div className="flex flex-col divide-y divide-surface-variant/40">
            {FAQ_ITEMS.map((item) => (
              <details key={item.question} className="group py-space-md">
                <summary className="font-label-md text-label-md uppercase text-on-surface cursor-pointer list-none">
                  {item.question}
                </summary>
                <p className="font-body-md text-body-md text-tertiary mt-space-xs">{item.answer}</p>
              </details>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
